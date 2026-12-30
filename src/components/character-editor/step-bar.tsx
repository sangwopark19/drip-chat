"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { EditorTab } from "@/lib/validation/character";
import { cn } from "@/lib/utils";

export type EditorStep = { tab: EditorTab; label: string; problems: number };
type Mode = "simple" | "advanced";

function ProblemCount({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={cn("inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-destructive/10 px-1 text-xs font-bold text-destructive", className)}>
      <span className="sr-only">확인할 항목 </span>{count}<span className="sr-only">개</span>
    </span>
  );
}

/** 「필수 N개 남음」: 누르면 문제 목록(하나뿐이면 그 칸)으로 간다. 다 채우면 사라진다. */
export function RequiredLeft({ count, onClick }: { count: number; onClick: () => void }) {
  if (!count) return null;
  return (
    <button type="button" onClick={onClick}
      className="min-h-11 shrink-0 rounded-md px-2 text-[13px] font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      필수 {count}개 남음
    </button>
  );
}

/**
 * 1024px 미만의 단계 한 줄: 이전 · 지금 단계(누르면 목록) · 다음.
 * 목록에는 모든 단계와 모드 전환이 있어 어느 탭이든 두 번, 모드도 두 번에 바뀐다. 넓은 화면은 EditorMode와 탭 줄을 그대로 쓴다.
 */
export function StepBar({ steps, active, mode, required, onStep, onMode, onRequired }: {
  steps: EditorStep[];
  active: EditorTab;
  mode: Mode;
  /** 이 단계에서 비어 있는 필수 항목 수. 간편 모드에서만 넘긴다 */
  required: number;
  onStep: (tab: EditorTab) => void;
  onMode: (mode: Mode) => void;
  onRequired: () => void;
}) {
  const index = steps.findIndex((s) => s.tab === active);
  const problems = steps.reduce((sum, s) => sum + s.problems, 0);
  const arrow = (step: EditorStep | undefined, name: string, Icon: typeof ChevronLeft) => (
    <Button type="button" variant="ghost" size="icon-lg" disabled={!step} onClick={() => step && onStep(step.tab)}
      aria-label={step ? `${name} 단계: ${step.label}` : `${name} 단계`} className="text-muted-foreground">
      <Icon />
    </Button>
  );
  return (
    <nav aria-label="작성 단계" className="mx-auto flex h-12 w-full max-w-2xl items-center gap-0.5 px-1">
      {arrow(steps[index - 1], "이전", ChevronLeft)}
      <DropdownMenu>
        <DropdownMenuTrigger className="group/step flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">
            {mode === "simple" ? "간편" : "상세"}<span className="sr-only"> 모드</span>
          </span>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">{index + 1}/{steps.length}</span>
          <span className="truncate text-[15px] font-bold">{steps[index]?.label}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/step:rotate-180" />
          {/* 모든 단계의 문제 수라 단계 이름이 아니라 목록 화살표 뒤에 둔다. 「필수 N개 남음」이 보이면 겹쳐 쓰지 않는다 */}
          {!required && <ProblemCount count={problems} />}
        </DropdownMenuTrigger>
        <DropdownMenuContent data-track-mask align="center" collisionPadding={8} className="w-[min(calc(100vw-1rem),24rem)] p-1.5">
          <DropdownMenuRadioGroup aria-label="편집 모드" value={mode} className="grid grid-cols-2 gap-1.5"
            onValueChange={(next) => { if (next !== mode) onMode(next as Mode); }}>
            {(["simple", "advanced"] as const).map((value) => (
              <DropdownMenuRadioItem key={value} value={value}
                className="min-h-11 rounded-lg border border-border pl-3 font-semibold data-[state=checked]:border-primary/50 data-[state=checked]:bg-primary/10 data-[state=checked]:text-primary">
                {value === "simple" ? "간편 모드" : "상세 모드"}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator className="my-1.5" />
          <DropdownMenuLabel className="sr-only">단계</DropdownMenuLabel>
          <DropdownMenuRadioGroup aria-label="단계" value={active} onValueChange={(next) => { if (next !== active) onStep(next as EditorTab); }}>
            {steps.map((step, i) => (
              <DropdownMenuRadioItem key={step.tab} value={step.tab}
                className="min-h-11 gap-2.5 pl-3 text-[15px] data-[state=checked]:font-bold data-[state=checked]:text-primary">
                <span className="w-4 shrink-0 text-center text-sm tabular-nums text-muted-foreground">{i + 1}</span>
                {step.label}
                <ProblemCount count={step.problems} className="ml-auto" />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <RequiredLeft count={required} onClick={onRequired} />
      {arrow(steps[index + 1], "다음", ChevronRight)}
    </nav>
  );
}
