"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { useLocalFlag, writeLocalFlag } from "./local-flag";

export const ONBOARDING_KEY = "drip.onboarding";

/** 소개 그림은 `pnpm art:generate`로 만든 public/images/onboarding/ 이미지 */
const SLIDES: { image: string; eyebrow: string; title: string; body: string }[] = [
  {
    image: "/images/onboarding/worlds.webp",
    eyebrow: "BL·HL·GL 전문",
    title: "BL도 HL도 GL도, 취향대로",
    body: "오피스 혐관부터 로판 빙의, 집착과 순애까지. 제작자들이 만든 여성향 이야기 속에서 오늘의 최애를 골라 보세요.",
  },
  {
    image: "/images/onboarding/persona.webp",
    eyebrow: "멀티 페르소나",
    title: "BL에선 남자로, HL·GL에선 여자로",
    body: "페르소나를 만들어 두면 BL 캐릭터와는 남성으로, HL·GL 캐릭터와는 여성으로 대화를 시작해요. 이름과 설정도 대화마다 바꿀 수 있어요.",
  },
  {
    image: "/images/onboarding/memory.webp",
    eyebrow: "오래 기억하는 캐릭터",
    title: "함께한 이야기를 잊지 않아요",
    body: "메모리북과 세부 기억 덕분에 캐릭터가 지난 사건과 약속을 기억하고, 관계가 조금씩 깊어져요.",
  },
  {
    image: "/images/onboarding/create.webp",
    eyebrow: "손쉬운 캐릭터 제작",
    title: "몇 줄이면 내 최애가 완성돼요",
    body: "이름과 성격만 적어도 AI가 소개와 설정, 첫 장면까지 채워 줘요. 어울리는 이미지도 바로 만들 수 있어요.",
  },
];

/**
 * 첫 방문 서비스 소개(4장). 한 번 닫으면 브라우저에 기억해 다시 열지 않는다.
 * onDone: 닫힌 뒤(건너뛰기·시작하기) 다음 안내(관계 장르 선택 등)를 이어서 열 때 쓴다.
 */
export function OnboardingDialog({ onDone }: { onDone?: () => void }) {
  const seen = useLocalFlag(ONBOARDING_KEY);
  const [index, setIndex] = useState(0);
  const open = seen === null;
  const slide = SLIDES[index];
  const last = index === SLIDES.length - 1;

  function finish() {
    writeLocalFlag(ONBOARDING_KEY, "1");
    onDone?.();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && finish()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md" showCloseButton={false}>
        <div className="relative h-56 overflow-hidden bg-muted/40">
          {/* 넘길 때 새 그림을 기다리지 않도록 모든 장을 겹쳐 미리 불러 두고 보이는 장만 바꾼다. */}
          {SLIDES.map((s, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={s.image}
              src={s.image}
              alt=""
              className={cn("absolute inset-0 size-full object-cover transition-opacity duration-300", i === index ? "opacity-100" : "opacity-0")}
            />
          ))}
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-background to-transparent" />
          <button
            type="button"
            onClick={finish}
            className="absolute right-3 top-3 rounded-full bg-black/45 px-3 py-1 text-xs text-white/90 backdrop-blur hover:bg-black/60 hover:text-white"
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
