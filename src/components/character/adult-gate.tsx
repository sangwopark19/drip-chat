import Link from "next/link";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { OpenAdultButton } from "./open-adult-button";
import type { PublicCover } from "@/lib/queries/public-covers";
import { PosterImage } from "./poster-image";
import { Button } from "@/components/ui/button";
import { adultEntryHref } from "@/lib/adult-entry";
import { POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { cn } from "@/lib/utils";

const fallback = ["#423553", "#221f32", "#bf8086", "#756582", "#27263c", "#4b253e"];

/** 전체 이용가 표지와 소개가 승인된 경우에만 표시하고 나머지는 여섯 색으로 가린다. */
export function AdultGate({ destination, guest, verified, expired, bonus, colors, preview }: {
  destination: string;
  guest: boolean;
  verified: boolean;
  expired: boolean;
  bonus: boolean;
  colors?: string[] | null;
  preview?: PublicCover;
}) {
  const detail = destination !== "/adult";
  const title = verified ? "성인작 보기가 꺼져 있어요" : expired ? "성인 인증 기간이 끝났어요" : "만 19세 이상만 볼 수 있어요";
  const action = guest ? "로그인하고 성인 인증하기" : expired ? "다시 인증하기" : "성인 인증하기";
  return (
    <section className={cn("mx-auto flex w-full flex-col items-center justify-center gap-6 px-2 py-7 text-center sm:py-12",
      detail ? "min-h-[60dvh] max-w-3xl md:flex-row md:gap-10 md:text-left" : "max-w-sm")}>
      {preview ? (
        <div className="relative aspect-[4/5] w-[min(65vw,37dvh)] max-w-80 shrink-0 overflow-hidden rounded-2xl bg-muted md:w-2/5">
          <PosterImage src={preview.imageUrl} priority />
          <span className="absolute top-3 right-3 grid size-8 place-items-center rounded-full border-2 border-red-600 bg-white text-sm font-black text-black">19</span>
        </div>
      ) : detail && (
        <div aria-hidden className="relative isolate grid aspect-[4/5] w-[min(60vw,31dvh)] max-w-72 shrink-0 place-items-center overflow-hidden rounded-2xl bg-[#302138] shadow-lg md:w-2/5">
          <div className="absolute -inset-12 -z-20 grid grid-cols-2 grid-rows-3 blur-[42px]">
            {(colors ?? fallback).map((backgroundColor, i) => <span key={i} style={{ backgroundColor }} />)}
          </div>
          <div className="absolute inset-0 -z-10 bg-linear-to-t from-black/50 via-black/10 to-black/25" />
          <div className="grid size-14 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/25">
            <LockKeyhole className="size-6" />
          </div>
        </div>
      )}
      <div className="flex w-full max-w-sm flex-col gap-3 break-keep">
        <div className={cn("flex items-center justify-center gap-2 text-sm font-semibold text-muted-foreground", detail && "md:justify-start")}>
          <span className="grid size-7 place-items-center rounded-full border-2 border-red-600 bg-white text-sm font-black text-black">19</span>
          청소년 이용불가
        </div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{preview?.name ?? title}</h1>
        {preview && <p className="border-b pb-5 text-base leading-relaxed break-words">{preview.intro}</p>}
        <p className="text-sm leading-relaxed text-balance text-muted-foreground">
          {preview ? "작품 본문과 대화는 만 19세 이상만 이용할 수 있어요." : verified ? "성인작 보기를 켜면 홈과 검색에도 성인 작품이 함께 표시돼요."
            : "휴대폰으로 성인 인증을 마치면 바로 볼 수 있어요."}
        </p>
        {guest && bonus && (
          <p className="mt-2 text-sm font-medium">신규 가입 시 {SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME} 지급 · {SIGNUP_BONUS_DAYS}일간 사용</p>
        )}
        {verified ? <OpenAdultButton /> : (
          <Button asChild className="mt-1 h-12 w-full font-semibold">
            <Link prefetch={false} href={adultEntryHref(destination, guest)}>{action}<ArrowRight /></Link>
          </Button>
        )}
        <Link href="/" className="inline-flex min-h-11 items-center justify-center text-sm text-muted-foreground hover:text-foreground">
          홈으로 돌아가기
        </Link>
      </div>
    </section>
  );
}
