"use client";

import { useMemo, useRef, useState } from "react";
import { Bold, Heading2, ImagePlus, List, Minus, Quote, Table2 } from "lucide-react";
import { IntroBody } from "@/components/character/intro-body";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { INTRO_IMAGES_MAX, introAssets, introHtml, introLimit, introMarkdown, type IntroFormat } from "@/lib/intro-design";
import { designHtml } from "@/lib/design-html";
import { Button } from "./button";
import { RichIntro, escapedText } from "./rich-intro";
import { BoxedTextarea, InfoTip, InputBox } from "./field";
import { hasProblem, type TabProps } from "./types";

const tools = [
  { title: "굵게", Icon: Bold, wrap: (s: string) => (s || "강조").split("\n").map(line => line ? "**" + line + "**" : "").join("\n") },
  { title: "소제목", Icon: Heading2, wrap: (s: string) => "## " + (s || "소제목") },
  { title: "인용", Icon: Quote, wrap: (s: string) => (s || "인용문").split("\n").map(line => "> " + line).join("\n") },
  { title: "목록", Icon: List, wrap: (s: string) => (s || "항목").split("\n").map(line => "- " + line).join("\n") },
  { title: "구분선", Icon: Minus, wrap: () => "---", insert: true },
  { title: "표", Icon: Table2, wrap: (s: string) => "| 항목 | 설명 |\n| --- | --- |\n" +
    (s || "이름").split("\n").map(line => "| " + line.replaceAll("|", "\\|") + " | 내용 |").join("\n") },
];

export function IntroField({ draft, problems, update }: TabProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const insertRef = useRef<((code: string) => void) | null>(null);
  const [richMode, setRichMode] = useState(false);
  const [backup, setBackup] = useState<{ description: string; introFormat: IntroFormat; converted: string }>();
  const [view, setView] = useState<"모바일" | "PC" | null>(null);
  const [pick, setPick] = useState(false);
  const { description: source, introFormat: format, images } = draft;
  const limit = introLimit(format);
  const invalid = hasProblem(problems, "description") || source.length > limit;
  const counts = { images: 0, missing: 0, overflow: 0 };
  if (format === "markdown" && source.length <= limit) introMarkdown(source.trim(), images, counts);
  const assets = introAssets(images);
  const html = useMemo(() => format === "html" ? introHtml(source.trim(), images) : null, [format, source, images]);
  const rich = richMode && format === "html";
  const imageCount = html?.labels.length ?? counts.images;

  function switchMode(mode: IntroFormat | "rich") {
    const target = mode === "rich" ? "html" : mode;
    if (mode === (rich ? "rich" : format)) return;
    const previous = backup?.introFormat === target && backup.converted === source ? backup : null;
    let next = previous?.description ?? source;
    if (!previous && mode === "rich" && format !== "html") next = escapedText(source);
    if (!previous && target !== "html" && html && /<[^>]+>|&(?:#|\w)/.test(source)) {
      // 서식을 벗길 때도 그림 코드는 남긴다. 입력 한도를 넘으면 잘라내지 않고 편집기에서 알린다.
      const plain = designHtml(source).text;
      if (html.error || !plain && source.trim()) {
        window.alert("원문을 보존하려면 먼저 HTML에서 지원하지 않는 부분을 확인해 주세요.");
        return;
      }
      if (!window.confirm("서식을 빼고 글과 그림 코드만 옮길까요? 저장 전 이 화면에서 원문을 복원할 수 있어요.\n\n" + plain.slice(0, 160))) return;
      next = plain;
    }
    if (mode === "rich") {
      const parsed = designHtml(next);
      if (next.length > introLimit("html") || parsed.error) {
        window.alert(parsed.error || "HTML로 바꾸면 30,000자가 넘어요. 먼저 원문을 줄여 주세요.");
        return;
      }
      if (parsed.issues.length && !window.confirm("꾸미기에서 글을 수정하면 지원하지 않는 서식은 빠져요. 계속할까요?")) return;
    }
    if (previous) setBackup(undefined);
    else if (next !== source || (mode === "rich" && !backup)) setBackup({ description: source, introFormat: format, converted: next });
    update({ description: next, introFormat: target });
    setRichMode(mode === "rich");
  }

  function apply(wrap: (s: string) => string, block: boolean, insert = false) {
    const input = field.current;
    if (!input) return;
    const start = insert ? input.selectionEnd : input.selectionStart;
    const end = input.selectionEnd;
    const before = source.slice(0, start);
    const after = source.slice(end);
    const prefix = block && before && !before.endsWith("\n") ? "\n" : "";
    const suffix = block && after && !after.startsWith("\n") ? "\n" : "";
    const body = wrap(source.slice(start, end));
    const text = before + prefix + body + suffix;
    update({ description: text + after });
    requestAnimationFrame(() => {
      input.focus({ preventScroll: true });
      input.setSelectionRange(text.length, text.length);
      input.scrollIntoView({ block: "nearest" });
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap gap-1">
        {(["plain", "markdown", "rich", "html"] as const).map(value => (
          <Button type="button" key={value} size="sm" variant={(rich ? "rich" : format) === value ? "secondary" : "ghost"}
            aria-pressed={(rich ? "rich" : format) === value} disabled={value === "rich" && (invalid && format === "html" || !!html?.error)} onClick={() => switchMode(value)}>
            {{ plain: "일반 글", markdown: "마크다운", rich: "바로 꾸미기", html: "HTML" }[value]}
          </Button>
        ))}
      </div>
      {backup && backup.description !== source && (
        <Button type="button" size="sm" className="self-start" variant="ghost" onClick={() => {
          if (!window.confirm("변환 전 원문으로 되돌릴까요? 이후에 쓴 내용은 사라져요.")) return;
          update({ description: backup.description, introFormat: backup.introFormat });
          setBackup(undefined);
          setRichMode(false);
        }}>변환 전 원문 복원</Button>
      )}
      {format !== "plain" && (
        <>
          <div role="group" aria-label="작품 소개 서식" className="flex flex-wrap items-center gap-0.5">
            {format === "markdown" && tools.map(({ title, Icon, wrap, insert }) => (
              <Button key={title} type="button" size="icon-lg" variant="ghost" className="[&_svg]:size-4" aria-label={title} title={title}
                onMouseDown={e => e.preventDefault()} onClick={() => apply(wrap, title !== "굵게", insert)}>
                <Icon />
              </Button>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={imageCount >= INTRO_IMAGES_MAX} onClick={() => setPick(true)}>
              <ImagePlus /> 공개 에셋 {imageCount}/{INTRO_IMAGES_MAX}
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">비공개·삭제된 에셋과 외부 이미지는 보이지 않아요.</p>
          {counts.missing > 0 && <p className="text-xs text-muted-foreground" role="status">표시할 수 없는 이미지가 {counts.missing}장 있어요. 에셋의 공개 여부와 코드를 확인하세요.</p>}
          {counts.overflow > 0 && <p className="text-xs text-destructive">이미지 {counts.overflow}장이 한도를 넘었어요. 앞에서부터 {INTRO_IMAGES_MAX}장만 보여요.</p>}
          <Dialog open={pick} onOpenChange={setPick}>
            <DialogContent className="max-h-[80dvh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>공개 에셋 삽입</DialogTitle>
                <DialogDescription>커서 위치에 이미지 코드를 넣어요. 공개 에셋은 최대 {INTRO_IMAGES_MAX}장까지 보여요.</DialogDescription>
              </DialogHeader>
              {!assets.length && <p className="text-sm text-muted-foreground">대표 이미지나 공개 에셋을 먼저 등록해 주세요.</p>}
              <div className="grid grid-cols-3 gap-2">
                {assets.map(asset => (
                  <button key={asset.id} type="button" className="min-w-0 rounded-lg p-1 text-xs hover:bg-accent" onClick={() => {
                    setPick(false);
                    if (rich) insertRef.current?.(asset.code);
                    else apply(() => "img:[" + asset.code + "]", true, true);
                  }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={asset.url} alt="" className="mb-1 aspect-square w-full rounded-md object-cover" />
                    <span className="block truncate">{asset.alt || asset.code}</span>
                  </button>
                ))}
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
      {rich ? <RichIntro assets={assets} source={source} change={description => update({ description })} invalid={invalid || !!html?.error} insertRef={insertRef} /> :
      <InputBox count={source.length} max={limit} invalid={invalid || !!counts.overflow}>
        <BoxedTextarea id="character-description" ref={field} value={source} onChange={e => update({ description: e.target.value })}
          placeholder="독자가 만날 인물과 이야기를 소개해 주세요" aria-invalid={invalid || !!counts.overflow || undefined}
          className="max-h-[55vh] min-h-40 overflow-y-auto" />
      </InputBox>}
      {html && (
        <div className="flex min-w-0 flex-col gap-2 text-xs leading-relaxed text-muted-foreground" data-track-mask>
          <p className="flex items-center gap-1">
            그림은 img:[코드] 자리에 공개 에셋으로 표시돼요.
            {!rich && <InfoTip label="HTML에서 쓸 수 있는 것">구획·색·테두리·정렬·접기·flex 배치를 지원해요. 외부 이미지·링크·스크립트는 제외해요.</InfoTip>}
          </p>
          {html.error && <p role="alert" className="text-destructive">{html.error}</p>}
          {html.issues.length > 0 && <ul className="list-disc pl-4" aria-label="제외되는 서식">{html.issues.slice(0, 8).map(i => <li key={i}>{i}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            {(["모바일", "PC"] as const).map(label => (
              <Button type="button" key={label} variant="outline" size="sm" onClick={() => setView(label)}>{label} 미리보기</Button>
            ))}
          </div>
          <Dialog open={!!view} onOpenChange={open => !open && setView(null)}>
            <DialogContent className="max-h-[90dvh] min-w-0 overflow-y-auto sm:max-w-3xl" data-track-mask>
              <DialogHeader>
                <DialogTitle>작품 소개 · {view}</DialogTitle>
                <DialogDescription>공개 화면에 표시할 내용이에요. 좁은 화면에서는 옆으로 밀어 확인하세요.</DialogDescription>
              </DialogHeader>
              <div className="min-w-0 overflow-x-auto">
                <div className="mx-auto rounded-xl border p-4 text-[15px] leading-relaxed" style={{ width: view === "PC" ? 680 : "min(100%, 350px)" }}>
                  <IntroBody name={draft.name.trim() || "미입력"} content={{ format: "html", nodes: html.nodes }} />
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
}
