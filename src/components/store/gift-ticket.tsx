import type { ReactNode } from "react";
import { ArrowRight, Check, Gift, Snowflake, Ticket, TreePine } from "lucide-react";
import { POINT_NAME } from "@/lib/config";
import type { ChargeGift } from "@/lib/coupon-gifts";
import { cn } from "@/lib/utils";

/*
 * 충전 2배 혜택의 공용 모양. 상점, 결제 확인 창, 대화방 충전, 결제 완료, 이벤트 페이지가 함께 쓴다.
 * 색만으로 구분하지 않도록 상태마다 바탕(짙은 채움·옅은 채움·빈칸), 테두리(홈이 파인 표·실선·점선), 글이 모두 다르다.
 */

/** applied: 이번 결제에 적용, held: 받아서 보관 중, none: 아직 없음, used: 이미 씀 */
export type TicketState = "applied" | "held" | "none" | "used";
type Theme = ChargeGift["theme"];

const STATUS: Record<TicketState, string> = { applied: "이번 결제에 적용", held: "보관 중", none: "아직 받지 않음", used: "사용 완료" };

const SOLID: Record<Theme, { body: string; stub: string }> = {
  christmas: { body: "bg-[#8f1730] text-white", stub: "bg-[#1f5138] text-[#ffe2a0]" },
  coupon: { body: "bg-primary text-primary-foreground", stub: "bg-primary-foreground/12 text-primary-foreground" },
  first: { body: "bg-primary text-primary-foreground", stub: "bg-primary-foreground/12 text-primary-foreground" },
};
const LINE: Record<Theme, string> = {
  christmas: "border-[#8f1730]/55 dark:border-[#ff9dad]/50",
  coupon: "border-primary/50",
  first: "border-primary/50",
};
const TINT: Record<Theme, string> = {
  christmas: "bg-[#fdf1ee] dark:bg-[#2c1519]",
  coupon: "bg-primary/[0.06]",
  first: "bg-primary/[0.06]",
};
const INK: Record<Theme, string> = {
  christmas: "text-[#8f1730] dark:text-[#ffb3bf]",
  coupon: "text-primary",
  first: "text-primary",
};

/** 표 양쪽을 나누는 절취선 자리의 반원 홈 */
const NOTCH = "[mask:radial-gradient(circle_7px_at_4rem_0,#0000_98%,#000)_top/100%_51%_no-repeat,radial-gradient(circle_7px_at_4rem_100%,#0000_98%,#000)_bottom/100%_51%_no-repeat]";

export function GiftTicket({ theme, state, title, status, children, action, className, pop, solid }: {
  theme: Theme;
  state: TicketState;
  title: string;
  status?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** 방금 받은 순간에만 한 번 튀어나온다. 모션 줄이기 설정에서는 움직이지 않는다. */
  pop?: boolean;
  /** 결제에 적용한 상태가 아니어도 바탕을 채운다(방금 받은 순간) */
  solid?: boolean;
}) {
  const filled = solid || state === "applied";
  const quiet = state === "none" || state === "used";
  const Icon = theme === "christmas" ? TreePine : Gift;
  const Badge = filled ? Check : state === "used" ? Check : Ticket;
  return (
    <div
      data-gift-state={state}
      className={cn(
        "relative flex min-w-0 overflow-hidden rounded-2xl",
        filled ? cn(SOLID[theme].body, NOTCH) : cn("border text-card-foreground", quiet ? "border-dashed bg-card" : cn("border-solid", TINT[theme]), state === "used" ? "border-border" : LINE[theme]),
        pop && "motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-500",
        className,
      )}
    >
      <div className={cn(
        "flex w-16 shrink-0 flex-col items-center justify-center gap-0.5 border-r-2 border-dashed",
        quiet ? "border-border bg-muted/60 text-muted-foreground" : cn(filled || theme === "christmas" ? SOLID[theme].stub : SOLID[theme].body, "border-[#ffe2a0]/60"),
      )}>
        <Icon aria-hidden className="size-6" />
        <span className="text-lg leading-tight font-extrabold tracking-tight">2배</span>
      </div>
      {theme === "christmas" && !quiet && (
        <div aria-hidden className={cn("absolute inset-0 overflow-hidden", filled ? "text-white/12" : "text-[#8f1730]/8 dark:text-white/7")}>
          <Snowflake className="absolute top-9 right-3 size-9" />
          <Snowflake className="absolute -right-3 -bottom-4 size-20" />
        </div>
      )}
      <div className="relative flex min-w-0 flex-1 flex-col gap-1.5 px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p className={cn("min-w-0 text-sm font-bold break-keep", !filled && state !== "used" && INK[theme])}>{title}</p>
          <span className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold",
            filled ? "bg-[#ffe2a0] text-[#4a0d1a]" : quiet ? "border border-dashed text-muted-foreground" : cn("border bg-card", LINE[theme], INK[theme]),
          )}>
            <Badge aria-hidden className="size-3" />{status ?? STATUS[state]}
          </span>
        </div>
        {children}
        {action}
      </div>
    </div>
  );
}

/** "10,000 → 20,000크라운"과 추가분, 대략의 대화 횟수. when은 이렇게 되는 조건("쿠폰 쓰면") */
export function GiftAmount({ base, total, extra, count, when, className, size = "md" }: {
  when?: string;
  base: number;
  total: number;
  extra: number;
  count?: string | null;
  className?: string;
  size?: "md" | "lg";
}) {
  const n = (value: number) => value.toLocaleString("ko-KR");
  return (
    <div className={cn("flex min-w-0 flex-col tabular-nums", className)}>
      <p className="flex flex-wrap items-baseline gap-x-1">
        <span className="text-sm font-medium opacity-75">{n(base)}</span>
        <ArrowRight aria-hidden className="relative top-0.5 size-3.5 shrink-0 opacity-75" />
        <span className="sr-only">에서 </span>
        <span className={cn("font-extrabold tracking-tight", size === "lg" ? "text-[26px] leading-8" : "text-xl leading-7")}>{n(total)}</span>
        <span className="text-sm font-semibold">{POINT_NAME}</span>
      </p>
      <p className="text-[13px] font-semibold break-keep">
        {when && `${when} `}+{n(extra)}{!when && " 더"}{count && <span className="font-medium"> · 대화 {count}</span>}
      </p>
    </div>
  );
}

export function GiftTermList({ terms, className }: { terms: string[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-x-2.5 text-xs leading-relaxed break-keep", className)}>
      {terms.map((term) => (
        <li key={term} className="whitespace-nowrap"><span aria-hidden className="mr-1 opacity-60">·</span>{term}</li>
      ))}
    </ul>
  );
}
