"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpen, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CREATION_LABELS, creationHref, type CreationType } from "@/lib/creation";
import { cn } from "@/lib/utils";
import { creationSteps, type GuideStep } from "./creation-steps";

const guides = {
  character: creationSteps("character"),
  game: creationSteps("game"),
  transfer: creationSteps("transfer"),
};

type Props = {
  kind?: CreationType;
  form?: RefObject<HTMLDivElement | null>;
  onStep?: (step: GuideStep | null) => void;
};

export function CreationGuide({ kind, form, onStep }: Props) {
  const [topic, setTopic] = useState<CreationType>("character");
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const before = useRef(0);
  const active = kind ?? topic;
  const steps = guides[active];
  const step = steps[index] ?? steps[0];
  const sections = Array.from(new Set(steps.map(s => s.section)));

  function move(next: number) {
    if (next < 0 || next >= steps.length) return;
    setIndex(next);
    onStep?.(steps[next]);
  }

  function toggle(value: boolean) {
    if (value) {
      before.current = window.scrollY;
      move(0);
    } else {
      onStep?.(null);
      if (form) requestAnimationFrame(() => window.scrollTo({ top: before.current, behavior: "instant" }));
    }
    setOpen(value);
  }

  // 가이드가 열려 있는 동안만 배경의 실제 입력칸을 비춘다. 이전 탭·주소·초안은 건드리지 않는다.
  useEffect(() => {
    if (!open || !form) return;
    let field: HTMLElement | null = null;
    const frame = requestAnimationFrame(() => {
      field = step.target ? form.current?.querySelector<HTMLElement>("#" + step.target) ?? null : null;
      field?.setAttribute("data-guide-target", "");
      const offset = window.innerWidth >= 1024 ? 300 : 236;
      const top = field ? window.scrollY + field.getBoundingClientRect().top - offset : 0;
      window.scrollTo({ top, behavior: "instant" });
    });
    return () => {
      cancelAnimationFrame(frame);
      field?.removeAttribute("data-guide-target");
    };
  }, [open, form, index, step.target]);

  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <button type="button" aria-label="만들기 가이드 보기" className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-md px-1 text-[13px] font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:text-sm">
          <BookOpen aria-hidden className="size-[19px]" />
          <span className={cn(kind && "hidden sm:inline")}>만들기 가이드 보기</span>
        </button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} overlayClassName={cn(form && "bg-black/20 supports-backdrop-filter:backdrop-blur-none")}
        className={cn("max-h-[85dvh] gap-4 overflow-y-auto rounded-2xl p-5 sm:max-w-lg",
          form && "top-auto bottom-3 max-h-[48dvh] translate-y-0 pb-[max(1rem,env(safe-area-inset-bottom))] lg:right-6 lg:bottom-6 lg:left-auto lg:max-h-[75dvh] lg:max-w-sm lg:translate-x-0")}
        onKeyDown={e => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            move(index + (e.key === "ArrowRight" ? 1 : -1));
          }
        }}>
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="flex items-center gap-2 text-base"><BookOpen aria-hidden className="size-5 text-primary" />만들기 가이드</DialogTitle>
          <DialogClose asChild><Button variant="ghost" size="icon-sm" aria-label="가이드 닫기"><X /></Button></DialogClose>
        </div>
        {!kind && <div className="flex gap-2" role="group" aria-label="제작 유형">
          {(["character", "game", "transfer"] as const).map((key, i) => (
            <Button key={key} size="sm" variant={key === active ? "default" : "outline"} aria-pressed={key === active}
              className="min-w-0 flex-1 px-1 text-xs sm:text-sm" onClick={() => { setTopic(key); setIndex(0); }}>
              {["캐릭터챗", "채팅 게임", "작품 이식"][i]}
            </Button>
          ))}
        </div>}
        <div role="group" aria-label="가이드 목차" className="flex flex-wrap gap-x-4 border-b">
          {sections.map(section => (
            <button type="button" key={section} aria-pressed={section === step.section}
              className="min-h-9 border-b-2 border-transparent text-[13px] font-semibold text-muted-foreground aria-pressed:border-primary aria-pressed:text-primary"
              onClick={() => move(steps.findIndex(s => s.section === section))}>{section}</button>
          ))}
        </div>
        <div aria-live="polite" aria-atomic className="space-y-2 break-keep">
          <h3 className="text-lg font-bold tracking-tight">{step.title}</h3>
          <DialogDescription className="leading-6">{step.text}</DialogDescription>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold tabular-nums text-primary">{index + 1} / {steps.length}</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={!index} onClick={() => move(index - 1)}><ArrowLeft />이전</Button>
            <Button type="button" onClick={() => index === steps.length - 1 ? toggle(false) : move(index + 1)}>
              {index === steps.length - 1 ? "마치기" : <>다음<ArrowRight /></>}
            </Button>
          </div>
        </div>
        {!kind && <DialogClose asChild><Link href={creationHref(active)} className="border-t pt-3 text-center font-semibold text-primary hover:underline">{CREATION_LABELS[active]}</Link></DialogClose>}
      </DialogContent>
    </Dialog>
  );
}
