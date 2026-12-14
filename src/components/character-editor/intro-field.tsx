"use client";

import { useRef, useState } from "react";
import { Bold, Heading2, ImagePlus, List, Minus, Quote, Table2 } from "lucide-react";
import { IntroBody } from "@/components/character/intro-body";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { INTRO_HTML_TRIAL, INTRO_IMAGES_MAX, introAssets, introHtml, introLimit, introMarkdown, type IntroFormat } from "@/lib/intro-design";
import { BoxedTextarea, InputBox } from "./field";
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
  const [pick, setPick] = useState(false);
  const { description: source, introFormat: format, images } = draft;
  const limit = introLimit(format);
  const invalid = hasProblem(problems, "description") || source.length > limit;
  const counts = { images: 0, missing: 0, overflow: 0 };
  if (format === "markdown" && source.length <= limit) introMarkdown(source.trim(), images, counts);
  const assets = introAssets(images);
  const html = format === "html" ? introHtml(source.trim()) : null;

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
        {(["plain", "markdown", ...(INTRO_HTML_TRIAL || format === "html" ? ["html"] : [])] as IntroFormat[]).map(value => (
          <Button type="button" key={value} size="sm" variant={format === value ? "secondary" : "ghost"}
            aria-pressed={format === value} onClick={() => update({ introFormat: value })}>
            {{ plain: "일반 글", markdown: "마크다운", html: "HTML 시험" }[value]}
          </Button>
        ))}
      </div>
      {format === "markdown" && (
        <>
          <div role="group" aria-label="작품 소개 서식" className="flex flex-wrap items-center gap-0.5">
            {tools.map(({ title, Icon, wrap, insert }) => (
              <Button key={title} type="button" size="icon-sm" variant="ghost" aria-label={title} title={title}
                onMouseDown={e => e.preventDefault()} onClick={() => apply(wrap, title !== "굵게", insert)}>
                <Icon />
              </Button>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={counts.images >= INTRO_IMAGES_MAX} onClick={() => setPick(true)}>
              <ImagePlus /> 공개 에셋 {counts.images}/{INTRO_IMAGES_MAX}
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">글을 선택해 꾸미고 ‘공개 미리보기’에서 확인하세요. 비공개·삭제된 에셋과 외부 이미지는 보이지 않아요.</p>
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
                    apply(() => "img:[" + asset.code + "]", true, true);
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
      <InputBox count={source.length} max={limit} invalid={invalid || !!counts.overflow}>
        <BoxedTextarea id="character-description" ref={field} value={source} onChange={e => update({ description: e.target.value })}
          placeholder="독자가 만날 인물과 이야기를 소개해 주세요" aria-invalid={invalid || !!counts.overflow || undefined}
          className="max-h-[55vh] min-h-40 overflow-y-auto" />
      </InputBox>
      {html && (
        <div className="flex min-w-0 flex-col gap-2 text-xs leading-relaxed text-muted-foreground" data-track-mask>
          <p>로컬 시험용이에요. 구획·정렬·글자색·접기를 확인하세요. 단축어와 상태창 변수는 작동하지 않아요.</p>
          {html.issues.length > 0 && <ul className="list-disc pl-4" aria-label="제외되는 서식">{html.issues.map(i => <li key={i}>{i}</li>)}</ul>}
          <p className="font-medium text-foreground">저장 후 표시 결과</p>
          <div className="rounded-lg border p-3 text-sm text-foreground [overflow-wrap:anywhere]">
            <IntroBody name={draft.name.trim() || "미입력"} content={{ format: "html", nodes: html.nodes }} />
          </div>
        </div>
      )}
    </div>
  );
}
