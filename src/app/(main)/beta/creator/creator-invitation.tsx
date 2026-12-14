"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { receiveBetaCreatorCrowns, requestBetaCreatorLink } from "@/lib/actions/beta-creator-crowns";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "areun.beta-creator.claim";
const LOGIN = "/login?next=%2Fbeta%2Fcreator";
/** 수령 카드: 혜택 카드 아래 흰 카드 */
const BOX = cn("flex flex-col gap-4 rounded-3xl p-5 sm:p-6", CARD);
const PRIMARY = "bg-brand h-11 rounded-xl font-semibold text-white";

export function CreatorInvitation({ accountEmail, granted }: { accountEmail: string | null; granted: boolean }) {
  const [token, setToken] = useState("");
  const [received, setReceived] = useState(granted);
  const [address, setAddress] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    // 메일의 비밀값을 서버 URL·방문 분석·소셜 로그인 콜백에 전달하지 않는다.
    const readLink = () => {
      const value = new URLSearchParams(window.location.hash.slice(1)).get("claim") ?? "";
      const fragment = /^[A-Za-z0-9_-]{43}$/.test(value) ? value : "";
      let saved = "";
      try {
        if (granted) sessionStorage.removeItem(STORAGE_KEY);
        else if (fragment) sessionStorage.setItem(STORAGE_KEY, fragment);
        saved = sessionStorage.getItem(STORAGE_KEY) ?? "";
        if (fragment) window.history.replaceState(window.history.state, "", window.location.pathname);
      } catch { /* 저장소를 쓸 수 없는 브라우저에서는 현재 링크로 확인한다. */ }
      setToken(fragment || saved);
      setMessage("");
    };
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, [granted]);

  if (received || granted) return (
    <div className={BOX}>
      <p role="status" className="flex items-start gap-2.5 text-[15px] leading-relaxed">
        <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        개발용 크라운 30,000개를 받았어요. 작품을 만들고 대화를 테스트할 때 쓸 수 있어요.
      </p>
      <Button asChild className={PRIMARY}><Link href="/character/new">첫 작품 만들기</Link></Button>
      <Link href="/store?tab=history" className="text-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">크라운 내역 보기</Link>
    </div>
  );
  if (!accountEmail) return (
    <div className={BOX}>
      <p className="text-[15px] leading-relaxed">선정된 제작자에게 개발용 크라운 30,000개를 드려요. 지원금을 받을 아른 계정으로 계속해 주세요.</p>
      {token && <p className="text-[13px] leading-relaxed text-muted-foreground">링크를 요청한 계정으로 로그인하세요. 수령 버튼이 보이지 않으면 이 메일의 링크를 다시 열어 주세요.</p>}
      <Button asChild className={PRIMARY}><Link href={LOGIN}>로그인하고 지원금 받기</Link></Button>
    </div>
  );
  return (
    <div className={BOX}>
      <p className="break-all text-[13px] text-muted-foreground">지원금을 받을 계정 · <span className="font-medium text-foreground">{accountEmail}</span></p>
      {token && (
        <form className="flex flex-col gap-3 border-b border-border/60 pb-5" onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const result = await receiveBetaCreatorCrowns(token);
            if (!result.ok) return setMessage(result.error);
            setReceived(true);
            try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* 저장소가 꺼져 있어도 지급은 완료됐다. */ }
          });
        }}>
          <p className="text-[15px] font-semibold">이 계정으로 클로즈베타 제작자 지원금을 받을까요?</p>
          <Button disabled={pending} type="submit" className={PRIMARY}>이 계정으로 30,000크라운 받기</Button>
        </form>
      )}
      <form className="flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await requestBetaCreatorLink(address);
          setMessage(result.ok ? "수령 대기 중인 선정 주소라면 30분 동안 쓸 수 있는 링크가 도착해요. 스팸함도 확인해 주세요." : result.error);
        });
      }}>
        <Label htmlFor="application-email">베타를 신청한 이메일</Label>
        <Input id="application-email" type="email" autoComplete="email" required maxLength={254} value={address} onChange={(e) => setAddress(e.target.value)} className="h-11 rounded-xl" />
        <Button type="submit" variant={token ? "outline" : "default"} disabled={pending} className={cn("h-11 rounded-xl font-semibold", !token && "bg-brand text-white")}>수령 링크 받기</Button>
      </form>
      <p role="status" aria-live="polite" className="-my-2 text-sm">{message}</p>
      <Link href="/feedback" className="self-start text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground">신청 주소 정정 문의</Link>
    </div>
  );
}
