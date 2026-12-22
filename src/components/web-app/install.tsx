"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Share, Smartphone, SquarePlus, X } from "lucide-react";
import { useLocalFlag, writeLocalFlag } from "@/components/legal/local-flag";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trackEvent } from "@/lib/analytics/track";
import { openInstallPrompt } from "@/lib/web-app";
import { useInstallWay } from "./use-web-app";

/*
 * 아른을 홈 화면에 추가하는 두 자리. 설치할 수 없는 화면(앱 안 브라우저·PC·이미 설치해 연 화면)에서는 아무것도 그리지 않는다.
 * - InstallRow: 마이페이지 '안내 및 설정'의 줄. 늘 있다.
 * - InstallTip: 채팅 목록의 카드. 대화를 이어 온 회원에게 기기마다 한 번만 보인다.
 */

const TIP_KEY = "drip.installTip";
/** 이번에 화면을 연 시각. 카드를 처음 보인 뒤 새로고침하거나 다시 들어오기 전까지만 남겨 둔다 */
const OPENED = String(Date.now());

function useInstall(from: "me" | "chats") {
  const way = useInstallWay();
  const [guide, setGuide] = useState(false);
  const start = () => {
    trackEvent("webapp_install_tap", { from });
    if (way === "ios") setGuide(true);
    else void openInstallPrompt().catch(() => {});
  };
  return { way, start, dialog: <IosGuide open={guide} onOpenChange={setGuide} /> };
}

export function InstallRow() {
  const { way, start, dialog } = useInstall("me");
  if (!way) return null;
  return (
    <li className="border-b border-border/50 last:border-b-0">
      <button
        type="button"
        onClick={start}
        className="group flex min-h-14 w-full items-center gap-3 rounded-lg px-1 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Smartphone aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-[15px]">홈 화면에 아른 추가</span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/70" />
      </button>
      {dialog}
    </li>
  );
}

export function InstallTip() {
  const { way, start, dialog } = useInstall("chats");
  const seen = useLocalFlag(TIP_KEY);
  const first = way !== null && seen === null;
  useEffect(() => {
    if (!first) return;
    writeLocalFlag(TIP_KEY, OPENED);
    trackEvent("webapp_tip_view");
  }, [first]);
  if (!way || (seen !== null && seen !== OPENED)) return null;
  return (
    <section aria-label="홈 화면에 추가 안내" className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card py-3 pr-1 pl-4">
      <div className="min-w-0 flex-1 break-keep">
        <p className="text-sm font-semibold">홈 화면에 아른을 추가해 보세요</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">다음부터 앱처럼 바로 열 수 있어요.</p>
      </div>
      <Button size="sm" className="h-10 shrink-0 rounded-full px-4" onClick={start}>
        {way === "ios" ? "방법 보기" : "추가"}
      </Button>
      <button
        type="button"
        aria-label="안내 닫기"
        onClick={() => writeLocalFlag(TIP_KEY, "closed")}
        className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
      >
        <X aria-hidden className="size-4" />
      </button>
      {dialog}
    </section>
  );
}

function IosGuide({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 break-keep p-5">
        <DialogHeader>
          <DialogTitle>홈 화면에 아른 추가하기</DialogTitle>
          <DialogDescription>추가하면 주소창 없이 앱처럼 열려요.</DialogDescription>
        </DialogHeader>
        <ol className="flex flex-col gap-4">
          <Step n={1} icon={<Share aria-hidden className="size-4" />} hint="안 보이면 주소창 옆 메뉴 버튼을 먼저 눌러 주세요.">
            브라우저의 <strong>공유</strong> 버튼을 눌러요
          </Step>
          <Step n={2} icon={<SquarePlus aria-hidden className="size-4" />} hint="안 보이면 아래쪽 ‘더 보기’를 누르거나 목록을 내려 주세요.">
            <strong>홈 화면에 추가</strong>를 눌러요
          </Step>
          <Step n={3}>
            오른쪽 위 <strong>추가</strong>를 누르면 끝이에요
          </Step>
        </ol>
        <p className="rounded-xl bg-muted/60 px-3 py-2.5 text-[13px] text-muted-foreground">홈 화면에서 처음 열면 로그인을 한 번 더 해야 할 수 있어요.</p>
        <Button className="h-11 rounded-xl" onClick={() => onOpenChange(false)}>
          확인
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function Step({ n, icon, hint, children }: { n: number; icon?: ReactNode; hint?: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary tabular-nums">
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="flex items-center gap-1.5 text-[15px]">
          <span>{children}</span>
          {icon && <span className="shrink-0 text-primary">{icon}</span>}
        </p>
        {hint && <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
    </li>
  );
}
