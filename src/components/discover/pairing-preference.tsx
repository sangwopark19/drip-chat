"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { DiscoverTab } from "@/lib/discover";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Shuffle, SlidersHorizontal, X } from "lucide-react";
import { AreunMark, AreunWordmark } from "@/components/brand/logo";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { homeSerif } from "@/lib/fonts";
import { PAIRING_FILTER_OPTIONS, writePairingCookie, type PairingFilter } from "@/lib/pairing";
import { cn } from "@/lib/utils";
import { usePairingPrompt } from "./use-pairing-prompt";

// 취향을 물을 때만 세 가지로 좁힌다. 홈에서 바꿀 때는 GL을 포함한 전체 필터를 쓴다.
const FIRST_VISIT_OPTIONS = [
  { value: "bl", label: "BL", caption: "두 남자의 로맨스" },
  { value: "hl", label: "HL", caption: "남녀의 로맨스" },
  { value: "all", label: "둘 다", caption: "장르 구분 없이" },
] as const;

export function PairingPreferenceDialog() {
  const router = useRouter();
  const title = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = usePairingPrompt();
  const [value, setValue] = useState<PairingFilter | null>(null);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-[#160f20]/80 supports-backdrop-filter:backdrop-blur-md dark:bg-[#0d0911]/70"
        className={cn(
          homeSerif.variable,
          "@container block max-h-[calc(100dvh-16px)] max-w-none overflow-y-auto rounded-[24px] bg-white px-3.5 pt-5 pb-6 text-[#4c293e] shadow-2xl ring-0 sm:max-w-none",
          "dark:bg-[#231c26] dark:text-[#fff5f9]",
          // 가로로 긴 화면은 제목과 버튼을 왼쪽에 놓고 오른쪽에 세 장면을 유지한다.
          "w-[min(420px,100%_-_2rem,max(260px,100dvh_-_172px))] [@media(height<650px)]:py-3",
          "[@media(height<540px)_and_(width>=470px)]:w-[min(100%_-_2rem,max(438px,100dvh_+_148px))]",
        )}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          title.current?.focus();
        }}
      >
        <DialogClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="취향 선택 닫기"
            className="absolute top-1.5 right-2 size-10 rounded-full text-muted-foreground @min-[410px]:top-1 @min-[410px]:right-auto @min-[410px]:left-1"
          >
            <X className="size-[18px]" />
          </Button>
        </DialogClose>
        <form
          className="grid @min-[410px]:grid-cols-[168px_1fr] @min-[410px]:grid-rows-2 @min-[410px]:gap-x-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!value) return;
            writePairingCookie(value);
            setOpen(false);
            router.refresh();
          }}
        >
          <header className="flex flex-col items-center gap-4 pb-[22px] text-center [@media(height<650px)]:gap-2 [@media(height<650px)]:pb-3 @min-[410px]:self-end">
            <div aria-hidden className="flex items-end gap-1.5">
              <AreunMark className="size-[26px]" />
              <AreunWordmark className="mb-0.5 h-[13px] text-[#67374f] dark:text-[#f1c7dd]" />
            </div>
            <DialogTitle
              ref={title}
              tabIndex={-1}
              className="font-serif text-[clamp(18px,6.25cqw,22px)] leading-8 font-semibold text-balance outline-none"
            >
              어떤 이야기에 설레세요?
            </DialogTitle>
            <DialogDescription className="sr-only">취향을 고르면 홈에서 작품을 추천해 드려요. 홈 상단에서 언제든 바꿀 수 있어요.</DialogDescription>
          </header>
          <div
            role="radiogroup"
            aria-label="추천 관계 장르"
            className="grid min-w-0 gap-2.5 [@media(height<650px)]:gap-2 @min-[410px]:col-start-2 @min-[410px]:row-span-2 @min-[410px]:row-start-1"
          >
            {FIRST_VISIT_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={cn(
                  "@container relative flex aspect-[3/1] w-full cursor-pointer flex-col justify-center gap-1 rounded-[14px] bg-[#251e2a] pl-[5%] text-white select-none",
                  "has-checked:outline-2 has-checked:outline-offset-2 has-checked:outline-[#a63970] dark:has-checked:outline-[#ef94c4]",
                )}
              >
                <input
                  type="radio"
                  name="pairing"
                  value={option.value}
                  checked={value === option.value}
                  onChange={() => setValue(option.value)}
                  className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0"
                />
                <Image
                  src={`/images/preference/${option.value}.webp`}
                  alt=""
                  fill
                  unoptimized
                  loading="eager"
                  fetchPriority="high"
                  className="rounded-[inherit] object-cover"
                />
                <span
                  aria-hidden
                  className="absolute inset-0 rounded-[inherit] bg-linear-to-r from-[#10091e]/55 to-transparent to-55% transition-colors peer-hover:from-[#10091e]/40 peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-4 peer-focus-visible:outline-white motion-reduce:transition-none"
                />
                <span className="relative flex items-center gap-1.5 font-serif text-[clamp(22px,8cqw,28px)] leading-tight font-semibold text-shadow-sm">
                  {option.label}
                  {value === option.value && (
                    <span aria-hidden className="grid size-[18px] place-items-center rounded-full bg-white text-[#9c3466]">
                      <Check className="size-3.5" strokeWidth={3} />
                    </span>
                  )}
                </span>
                <span className="relative text-xs leading-4 font-medium text-shadow-md">{option.caption}</span>
              </label>
            ))}
          </div>
          <Button
            type="submit"
            disabled={!value}
            className={cn(
              "mt-[22px] h-12 w-full gap-2 rounded-[14px] border-0 bg-[#9c356a] text-base font-semibold text-white hover:bg-[#852857]",
              "disabled:bg-[#d9b5c0] disabled:text-[#684154] disabled:opacity-100 dark:disabled:bg-[#503747] dark:disabled:text-[#d9b5c0]",
              "[@media(height<650px)]:mt-3 @min-[410px]:self-start",
            )}
          >
            추천 작품 보기 <ArrowRight aria-hidden className="size-[18px]" />
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PairingSwitch({ value, tabs }: { value: PairingFilter; tabs: DiscoverTab[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={`홈 선호 장르 설정 · ${value === "all" ? "전체" : value.toUpperCase()}`}
        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold hover:bg-muted hover:text-primary">
        <SlidersHorizontal className="size-5" />
        {value !== "all" && <span className="text-primary">{value.toUpperCase()}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-2rem)] gap-3 overflow-y-auto p-4">
        <b>홈 선호 장르</b>
        <p className="text-sm text-muted-foreground">홈 추천에 적용돼요. 아래에서 장르별 순위도 볼 수 있어요.</p>
        <div className="grid grid-cols-4 gap-1" role="group" aria-label="추천 관계 장르">
          {PAIRING_FILTER_OPTIONS.map((o) => (
            <button key={o.value} type="button" aria-pressed={value === o.value}
              onClick={() => {
                writePairingCookie(o.value);
                setOpen(false);
                router.refresh();
              }}
              className="h-11 rounded-lg bg-muted font-semibold aria-pressed:bg-primary aria-pressed:text-primary-foreground">
              {o.label}
            </button>
          ))}
        </div>
        <nav aria-label="전체 둘러보기" className="grid grid-cols-3 gap-1 border-t pt-2">
          {tabs.filter(t => !["/", "/ranking", "/tags"].includes(t.href)).map(t => (
            <Link key={t.href} href={t.href} prefetch={false} onClick={() => setOpen(false)}
              className="flex min-h-11 items-center justify-center rounded-md px-1 text-center text-sm font-semibold break-all hover:bg-muted">
              {t.label}{t.adult && <span className="ml-1 rounded bg-red-700 px-1 text-[10px] text-white">19</span>}
            </Link>
          ))}
        </nav>
        <a href="/random" className="flex min-h-11 items-center gap-2 border-t pt-2 font-medium hover:text-primary">
          <Shuffle className="size-4" />랜덤 캐릭터
        </a>
      </PopoverContent>
    </Popover>
  );
}
