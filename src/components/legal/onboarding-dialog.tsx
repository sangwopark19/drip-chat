"use client";

import { useState } from "react";
import { BrainCircuit, ChevronLeft, ChevronRight, Compass, UsersRound, WandSparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { useLocalFlag, writeLocalFlag } from "./local-flag";

export const ONBOARDING_KEY = "drip.onboarding";

const SLIDES: { icon: LucideIcon; eyebrow: string; title: string; body: string; glow: string }[] = [
  {
    icon: WandSparkles,
    eyebrow: "손쉬운 캐릭터 제작",
    title: "몇 줄이면 나만의 캐릭터가 완성돼요",
    body: "이름과 성격만 적어도 AI가 소개와 설정을 함께 채워 줘요. 어울리는 이미지도 바로 만들 수 있어요.",
    glow: "from-fuchsia-500/40 to-violet-500/30",
  },
  {
    icon: Compass,
    eyebrow: "다양한 세계관",
    title: "로맨스부터 판타지, 추리까지",
    body: "크리에이터들이 만든 수많은 세계관 중에서 오늘 들어가 보고 싶은 이야기를 골라 보세요.",
    glow: "from-sky-500/40 to-indigo-500/30",
  },
  {
    icon: BrainCircuit,
    eyebrow: "오래 기억하는 캐릭터",
    title: "함께한 이야기를 잊지 않아요",
    body: "메모리북과 세부 기억 덕분에 캐릭터가 지난 사건과 약속을 기억하고 자연스럽게 이어 가요.",
    glow: "from-emerald-500/40 to-teal-500/30",
  },
  {
    icon: UsersRound,
    eyebrow: "멀티 페르소나",
    title: "대화마다 다른 내가 될 수 있어요",
    body: "여러 페르소나를 만들어 두고, 같은 캐릭터와도 매번 다른 모습으로 새로운 이야기를 시작해 보세요.",
    glow: "from-amber-500/40 to-rose-500/30",
  },
];

/**
 * 첫 방문 서비스 소개(4장). 한 번 닫으면 브라우저에 기억해 다시 열지 않는다.
 * onDone: 닫힌 뒤(건너뛰기·시작하기) 다음 안내(추천 성향 선택 등)를 이어서 열 때 쓴다.
 */
export function OnboardingDialog({ onDone }: { onDone?: () => void }) {
  const seen = useLocalFlag(ONBOARDING_KEY);
  const [index, setIndex] = useState(0);
  const open = seen === null;
  const slide = SLIDES[index];
  const Icon = slide.icon;
  const last = index === SLIDES.length - 1;

  function finish() {
    writeLocalFlag(ONBOARDING_KEY, "1");
    onDone?.();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && finish()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md" showCloseButton={false}>
        <div className="relative flex h-56 items-center justify-center overflow-hidden bg-muted/40">
          <div aria-hidden className={cn("absolute size-56 rounded-full bg-gradient-to-br blur-3xl", slide.glow)} />
          <span className="bg-brand relative flex size-20 items-center justify-center rounded-3xl text-white shadow-xl shadow-primary/30">
            <Icon className="size-10" />
          </span>
          <button
            type="button"
            onClick={finish}
            className="absolute right-3 top-3 rounded-full px-3 py-1 text-xs text-muted-foreground hover:bg-background/60 hover:text-foreground"
          >
            건너뛰기
          </button>
        </div>
        <div className="flex flex-col gap-2 px-6 pb-2 pt-6 text-center">
          <p className="text-xs font-semibold text-primary">{slide.eyebrow}</p>
          <DialogTitle className="text-lg font-bold">{slide.title}</DialogTitle>
          <DialogDescription className="min-h-12 text-sm leading-relaxed">{slide.body}</DialogDescription>
        </div>
        <div className="flex justify-center gap-1.5 py-3" aria-label={`${SLIDES.length}장 중 ${index + 1}번째`}>
          {SLIDES.map((s, i) => (
            <button
              key={s.eyebrow}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`${i + 1}번째 소개`}
              aria-current={i === index ? "step" : undefined}
              className={cn("h-1.5 rounded-full transition-all", i === index ? "w-5 bg-primary" : "w-1.5 bg-muted-foreground/40")}
            />
          ))}
        </div>
        <div className="flex gap-2 px-6 pb-6 pt-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 flex-1 rounded-xl"
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            disabled={index === 0}
          >
            <ChevronLeft /> 이전
          </Button>
          {last ? (
            <Button type="button" className="bg-brand h-11 flex-1 rounded-xl font-semibold text-white" onClick={finish}>
              {APP_NAME} 시작하기
            </Button>
          ) : (
            <Button type="button" className="h-11 flex-1 rounded-xl font-semibold" onClick={() => setIndex((i) => i + 1)}>
              다음 <ChevronRight />
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
