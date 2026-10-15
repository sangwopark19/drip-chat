"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import type { BannerData } from "@/components/discover/banner-carousel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLocalFlag } from "@/components/legal/local-flag";
import { ONBOARDING_KEY } from "@/components/legal/onboarding-dialog";

const STORAGE_KEY = "drip.popupHidden";
const listeners = new Set<() => void>();

/** 브라우저 기준 오늘 날짜 (YYYY-MM-DD) */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function readRaw() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): Record<string, string> {
  try {
    const value = JSON.parse(raw || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function hideToday(id: string) {
  const day = today();
  // 지난 날짜 기록은 정리하고 오늘 숨긴 배너만 남긴다.
  const next = Object.fromEntries(Object.entries(parse(readRaw())).filter(([, v]) => v === day));
  next[id] = day;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 저장할 수 없으면 이번 방문 동안만 닫힌다.
  }
  for (const l of listeners) l();
}

/** 홈 진입 팝업. "오늘 하루 보지 않기"는 브라우저(localStorage)에 기억한다 */
export function PopupBanner({ banners, enabled = true }: { banners: BannerData[]; enabled?: boolean }) {
  // 서버 렌더링과 첫 하이드레이션에서는 띄우지 않고, 브라우저에서 저장값을 읽은 뒤 판단한다.
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const [closed, setClosed] = useState<string[]>([]);
  // 첫 방문 서비스 소개(온보딩)를 마친 뒤에만 띄운다.
  const onboarded = useLocalFlag(ONBOARDING_KEY);

  if (!enabled || raw === null || onboarded === null || onboarded === "pending") return null;
  const hidden = parse(raw);
  const day = today();
  const current = banners.find((b) => hidden[b.id] !== day && !closed.includes(b.id));
  if (!current) return null;

  const close = () => setClosed((list) => [...list, current.id]);

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-sm" showCloseButton={false}>
        <Link href={current.href} onClick={close} className="relative block aspect-[4/5] w-full bg-muted">
          {current.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current.imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 p-5">
            {current.label && (
              <span className="w-fit rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur">
                {current.label}
              </span>
            )}
            <DialogTitle className="text-xl font-bold leading-tight text-white">{current.title}</DialogTitle>
            <DialogDescription className="line-clamp-2 text-sm text-white/85">
              {current.subtitle || "자세히 보려면 눌러 주세요"}
            </DialogDescription>
          </div>
        </Link>
        <div className="grid grid-cols-2 border-t border-border/70">
          <Button
            variant="ghost"
            className="h-12 rounded-none text-muted-foreground"
            onClick={() => {
              hideToday(current.id);
              close();
            }}
          >
            오늘 하루 보지 않기
          </Button>
          <Button variant="ghost" className="h-12 rounded-none border-l border-border/70 font-semibold" onClick={close}>
            닫기
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
